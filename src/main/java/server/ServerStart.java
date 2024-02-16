package server;

import com.sun.corba.se.internal.CosNaming.BootstrapServer;
import io.netty.bootstrap.ServerBootstrap;
import io.netty.channel.Channel;
import io.netty.channel.ChannelFuture;
import io.netty.channel.ChannelInitializer;
import io.netty.channel.EventLoopGroup;
import io.netty.channel.epoll.Epoll;
import io.netty.channel.epoll.EpollEventLoopGroup;
import io.netty.channel.epoll.EpollServerSocketChannel;
import io.netty.channel.nio.NioEventLoopGroup;
import io.netty.channel.socket.nio.NioServerSocketChannel;
import io.netty.handler.codec.http.HttpObjectAggregator;
import io.netty.handler.codec.http.HttpServerCodec;
import io.netty.handler.codec.http.websocketx.WebSocketServerProtocolHandler;
import io.netty.handler.stream.ChunkedWriteHandler;
import io.netty.handler.timeout.IdleStateHandler;
import server.handler.WebSocketTransferHandler;

import java.net.InetSocketAddress;
import java.util.concurrent.TimeUnit;

public class ServerStart {


    public static void main(String[] args) throws InterruptedException {

    //创建事件循环组
        EventLoopGroup parentGroup= Epoll.isAvailable()?new EpollEventLoopGroup(): new NioEventLoopGroup();
        EventLoopGroup childGroup= Epoll.isAvailable()?new EpollEventLoopGroup(): new NioEventLoopGroup();
   try {
       //创建启动器
       ServerBootstrap serverBootstrap= new ServerBootstrap()
               .group(parentGroup,childGroup)
               .channel(Epoll.isAvailable()? EpollServerSocketChannel.class: NioServerSocketChannel.class)
               .localAddress(new InetSocketAddress(8080))
               .childHandler(new ChannelInitializer() {
                   //设置初始化程序
                   @Override
                   protected void initChannel(Channel channel) throws Exception {
                    //添加心跳检测客户端
                       channel.pipeline().addLast(new IdleStateHandler(60*30,0,0, TimeUnit.SECONDS))
                               //添加服务器编解码器
                               .addLast(new HttpServerCodec())
                               //添加数据分块写入
                               .addLast(new ChunkedWriteHandler())
                               //添加http聚合器
                               .addLast(new HttpObjectAggregator(8192))
                               //设置websocket处理程序
                               .addLast("ws",new WebSocketServerProtocolHandler("/ratel"))
                               .addLast(new WebSocketTransferHandler());

                   }
               });
       //绑定服务器并开始监听端口
       ChannelFuture sync = serverBootstrap.bind().sync();

       //等待服务器关闭
       sync.channel().closeFuture().sync();
   }
   finally {
       parentGroup.shutdownGracefully();
       childGroup.shutdownGracefully();

   }

    }
}
