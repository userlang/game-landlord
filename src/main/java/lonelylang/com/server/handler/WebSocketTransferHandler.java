package lonelylang.com.server.handler;

import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.SimpleChannelInboundHandler;
import io.netty.handler.codec.http.websocketx.TextWebSocketFrame;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.timeout.IdleState;
import io.netty.handler.timeout.IdleStateEvent;
import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.poker.enums.ClientStatus;
import lonelylang.com.poker.enums.ServerEventCode;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;
import lonelylang.com.server.common.JsonUtils;
import lonelylang.com.server.event.ServerEventListener;

import java.util.Map;
import java.util.Objects;

public class WebSocketTransferHandler extends SimpleChannelInboundHandler<TextWebSocketFrame> {


    /**
     * 解析接收到的TextWebSocketFrame
     * @param channelHandlerContext
     * @param textWebSocketFrame
     * @throws Exception
     */
    @Override
    protected void channelRead0(ChannelHandlerContext channelHandlerContext, TextWebSocketFrame textWebSocketFrame) throws Exception {


            //解析textWebSocketFrame消息
         Map msg = JsonUtils.fromJson(textWebSocketFrame.text(), Map.class);

         ServerEventCode code= ServerEventCode.valueOf(msg.get("code")+"");
         //如果不是心跳事件
        if(!Objects.equals(code,ServerEventCode.CODE_CLIENT_HEAD_BEAT)){
             ClientSide clientSide = ServerContext.CLIENT_SIDE_MAP.get(getId(channelHandlerContext.channel()));
            ServerEventListener.get(code).call(clientSide,msg.get("data")+"");

        }



    }

    public static void main(String[] args) {
        System.out.println(ServerEventCode.CODE_CLIENT_HEAD_BEAT);
    }

    //该函数中处理异常情况，如果出现了IO异常则默认客户端下线，并进行相应处理
    @Override
    public void exceptionCaught(ChannelHandlerContext ctx, Throwable cause) throws Exception {
        if(cause instanceof  java.io.IOException){
            clientOfflineEvent(ctx.channel());
        }else {
            cause.printStackTrace();
        }

    }

    ///客户端下线逻辑
    private void clientOfflineEvent(Channel channel) {

         int clientId = getId(channel);
         ClientSide client = ServerContext.CLIENT_SIDE_MAP.get(clientId);
         if(client!=null){
                //玩家离线
            ServerEventListener.get(ServerEventCode.CODE_CLIENT_OFFLINE).call(client, null);

         }
    }

    //处理用户事件，例如 心跳超时，websocket握手完成，客户端下线？客户端链接初始化操作等
    @Override
    public void userEventTriggered(ChannelHandlerContext ctx, Object evt) throws Exception {
        if(evt instanceof IdleStateEvent){
            IdleStateEvent event=(IdleStateEvent)evt;
            if(event.state()== IdleState.READER_IDLE){//如果当前状态是空闲
              try{
                  //关闭通道
                  clientOfflineEvent(ctx.channel());
                  ctx.channel().close();
              }catch (Exception e){
              }

            }
        }else if (evt instanceof  WebSocketServerProtocolHandler.HandshakeComplete){//握手完成
             Channel channel = ctx.channel();
             //创建客户端
            ClientSide clientSide=new ClientSide(getId(channel), ClientStatus.TO_CHOOSE,channel);
            clientSide.setNickname(clientSide.getId()+"");
            clientSide.setRole(1);//玩家
            //把客户端存储到上下文中
            ServerContext.CLIENT_SIDE_MAP.put(clientSide.getId(), clientSide);
            new Thread(() -> {
                try {
                    Thread.sleep(2000L);
                    //通知客户端客户端加入成功
                    ChannelUtils.pushToClient(channel, ClientEventCode.CODE_CLIENT_CONNECT, String.valueOf(clientSide.getId()));
                   //通知客户端设置昵称
                    ChannelUtils.pushToClient(channel, ClientEventCode.CODE_CLIENT_NICKNAME_SET, null);
                } catch (InterruptedException ignored) {
                }
            }).start();

        }else {
            super.userEventTriggered(ctx, evt);
        }

    }

    /**
     * 获取通道对应的客户端id
     */
    public  int  getId(Channel channel){
         String longId = channel.id().asLongText();
         Integer clientId = ServerContext.CHANNEL_ID_MAP.get(longId);
         if(null==clientId){
             clientId = ServerContext.getClientId();//加1个客户端
             ServerContext.CHANNEL_ID_MAP.put(longId,clientId);
         }
         return clientId;
    }



}
