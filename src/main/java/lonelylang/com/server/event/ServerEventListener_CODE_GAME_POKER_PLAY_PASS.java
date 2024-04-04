package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;

import java.util.HashMap;
import java.util.LinkedList;
import java.util.Map;

//放弃出牌事件
public class ServerEventListener_CODE_GAME_POKER_PLAY_PASS implements ServerEventListener{


    @Override
    public void call(ClientSide client, String data) {
        //根据当前客户端获取房间号

         Room room = ServerContext.getRoomId(client.getRoomId());
         if(null!=room){//如果房间不等于空
             //如果当前客户端 不等于当前房间出牌客户端
             if(client.getId()==room.getCurrentSellClient()){
                 //如果当前客户端不等于上家出牌客户端
                 if(client.getId()!=room.getLastSellClient()){
                     //获取下一个客户端
                     ClientSide next = client.getNext();
                     room.setCurrentSellClient(next.getId());//设置成当前出牌客户端

                       LinkedList<ClientSide> clientSideList = room.getClientSideList();
                     for (ClientSide citem:clientSideList){
                         Map<String,Object> result=new HashMap<>();
                         result.put("clientId",client.getId());
                         result.put("clientNickname",client.getNickname());
                         result.put("nextClientId",next.getId());
                         result.put("nextClientNickname",next.getNickname());
                         if(citem.getRole()==1){//玩家
                             ChannelUtils.pushToClient(citem.getChannel(),ClientEventCode.CODE_GAME_POKER_PLAY_PASS,result.toString());
                         }
                     }


                 }else {
                     //不允许不出
                     ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_POKER_PLAY_CANT_PASS, null);
                 }


             }else {
                 //顺序错误
                 ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_GAME_POKER_PLAY_ORDER_ERROR, null);
             }

         }


    }
}
